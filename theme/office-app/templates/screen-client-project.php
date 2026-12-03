<?php
/**
 * Проект для клиента: направления и задачи со статусами, заметки проекта, только чтение.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_project = $args['data']['project'];
$office_dirs    = $args['data']['directions'];
$office_notes   = $args['data']['notes'];
$office_tasks   = office_count_tasks( $office_dirs );
$office_done    = 0;
foreach ( $office_dirs as $office_d ) {
	$office_done += count( array_filter( $office_d['children'], static fn( $t ) => 'done' === $t['status'] ) );
}
?>
<main class="main" id="main">
	<?php office_mbar( (bool) $office_notes ); ?>
	<section class="setp" aria-label="Сводка проекта">
		<div class="setp__p">
			<div class="prop"><span class="prop__l">Задачи</span><span class="prop__v"><?php echo (int) $office_tasks; ?></span></div>
			<div class="prop"><span class="prop__l">Готово</span><span class="prop__v"><?php echo (int) $office_done; ?> из <?php echo (int) $office_tasks; ?></span></div>
		</div>
		<?php if ( $office_notes ) : ?>
			<div class="setp__b"><?php office_side_toggle(); ?></div>
		<?php endif; ?>
	</section>

	<div class="pathbar">
		<nav aria-label="Путь">
			<ol class="crumbs">
				<li><a href="<?php echo esc_url( home_url( '/' ) ); ?>">Проекты</a></li>
			</ol>
		</nav>
	</div>

	<header class="ttl">
		<h1 class="page-title"><?php echo esc_html( $office_project['title'] ); ?></h1>
		<?php office_when_menu( $office_project['created_at'] ?? null, $office_project['activity_at'], false ); ?>
	</header>

	<div class="page">

		<?php if ( ! $office_dirs ) : ?>
			<p class="empty">В проекте пока нет задач.</p>
		<?php endif; ?>

		<?php foreach ( $office_dirs as $office_d ) : ?>
			<section class="group dcard" aria-labelledby="d<?php echo (int) $office_d['id']; ?>-title"<?php echo ! empty( $office_d['implicit'] ) ? ' data-implicit' : ''; ?>>
				<div class="dcard__head">
					<h2 class="section-title" id="d<?php echo (int) $office_d['id']; ?>-title"><?php echo esc_html( $office_d['title'] ); ?></h2>
				</div>
				<?php if ( ! $office_d['children'] ) : ?>
					<p class="block-empty">Задач пока нет.</p>
				<?php else : ?>
					<ul class="tree">
						<?php
						foreach ( $office_d['children'] as $office_t ) {
							office_client_row( $office_t );
						}
						?>
					</ul>
				<?php endif; ?>
			</section>
		<?php endforeach; ?>

	</div>
</main>

<?php if ( $office_notes ) : ?>
<?php office_rcol_start( 'Заметки проекта', '', false ); ?>
		<section class="block" aria-labelledby="pn-title">
			<div class="block__head">
				<h2 class="section-title" id="pn-title">Заметки</h2>
			</div>
			<?php
			foreach ( $office_notes as $office_n ) {
				office_client_note( $office_n );
			}
			?>
		</section>
<?php office_rcol_end(); ?>
<?php endif; ?>
