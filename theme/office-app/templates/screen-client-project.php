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
?>
<main class="main<?php echo $office_notes ? ' main--side' : ''; ?>" id="main">
	<div class="page">

		<header class="page-head">
			<div class="page-head__top">
				<?php echo office_nav_toggle(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<nav aria-label="Путь">
					<ol class="crumbs">
						<li><a href="<?php echo esc_url( home_url( '/' ) ); ?>">Проекты</a></li>
					</ol>
				</nav>
			</div>
			<div class="page-head__title-row">
				<h1 class="page-title"><?php echo esc_html( $office_project['title'] ); ?></h1>
				<?php office_when_menu( $office_project['created_at'] ?? null, $office_project['activity_at'], false ); ?>
			</div>
		</header>

		<?php if ( ! $office_dirs ) : ?>
			<p class="empty">В проекте пока нет задач.</p>
		<?php endif; ?>

		<?php foreach ( $office_dirs as $office_d ) : ?>
			<section class="group dcard" aria-labelledby="d<?php echo (int) $office_d['id']; ?>-title">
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
<aside class="side" aria-label="Заметки проекта">
	<div class="side__scroll">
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
	</div>
</aside>
<?php endif; ?>
