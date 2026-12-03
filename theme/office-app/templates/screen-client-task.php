<?php
/**
 * Задача для клиента: путь, статус, заметки и подзадачи, только чтение (чек-листов у клиента нет).
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_task     = $args['data']['task'];
$office_path     = $args['data']['path'];
$office_children = $args['data']['children'];
$office_notes    = $args['data']['notes'];
$office_status   = (string) $office_task['status'];
$office_done     = count( array_filter( $office_children, static fn( $c ) => 'done' === $c['status'] ) );
$office_side     = (bool) $office_children;
?>
<main class="main" id="main">
	<?php office_mbar( $office_side ); ?>
	<section class="setp" aria-label="Сводка задачи">
		<div class="setp__p">
			<div class="prop"><span class="prop__l">Посты</span><span class="prop__v"><?php echo (int) count( $office_notes ); ?></span></div>
			<?php if ( $office_children ) : ?>
				<div class="prop"><span class="prop__l">Подзадачи</span><span class="prop__v"><?php echo (int) $office_done; ?> из <?php echo (int) count( $office_children ); ?></span></div>
			<?php endif; ?>
		</div>
		<?php if ( $office_side ) : ?>
			<div class="setp__b"><?php office_side_toggle(); ?></div>
		<?php endif; ?>
	</section>

	<div class="pathbar">
		<nav aria-label="Путь">
			<ol class="crumbs">
				<?php foreach ( $office_path as $office_a ) : ?>
					<li><a href="<?php echo esc_url( $office_a['url'] ); ?>"><?php echo esc_html( $office_a['title'] ); ?></a></li>
				<?php endforeach; ?>
			</ol>
		</nav>
	</div>

	<header class="ttl">
		<h1 class="page-title"><?php echo esc_html( $office_task['title'] ); ?></h1>
		<span class="chip chip--static"><span class="st-dot" data-status="<?php echo esc_attr( $office_status ); ?>"></span><?php echo esc_html( OFFICE_APP_STATUSES[ $office_status ] ); ?></span>
		<?php office_when_menu( $office_task['created_at'], $office_task['updated_at'], true ); ?>
	</header>

	<div class="page">
		<div class="page__main">

			<section class="feed" aria-labelledby="feed-title">
				<div class="feed__head">
					<h2 class="section-title" id="feed-title">Посты</h2>
				</div>
				<?php if ( ! $office_notes ) : ?>
					<div class="panel empty feed__empty">
						<p>Заметок для просмотра пока нет.</p>
					</div>
				<?php endif; ?>
				<?php
				foreach ( $office_notes as $office_n ) {
					office_client_note( $office_n );
				}
				?>
			</section>

			<?php if ( Office\Core\Projects::tab_on( (int) $office_task['project_id'], 'talk' ) ) : ?>
				<?php office_comments_block( (int) $office_task['id'], false ); ?>
			<?php endif; ?>

		</div>
	</div>
</main>

<?php if ( $office_side ) : ?>
<?php office_rcol_start( 'Подзадачи', '', false ); ?>
		<?php if ( $office_children ) : ?>
			<section class="block" aria-labelledby="sub-title">
				<div class="block__head">
					<h2 class="section-title" id="sub-title">Подзадачи <span class="count"><?php echo count( $office_children ); ?></span></h2>
					<span class="block__meta"><?php echo $office_done ? esc_html( office_count( $office_done, 'готова', 'готовы', 'готовы' ) ) : ''; ?></span>
				</div>
				<ul class="tree tree--flat">
					<?php
					foreach ( $office_children as $office_child ) {
						office_client_row( $office_child );
					}
					?>
				</ul>
			</section>
		<?php endif; ?>
<?php office_rcol_end(); ?>
<?php endif; ?>
